package com.queuelite.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

import com.queuelite.config.AppConfig;
import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.repository.ClinicRepository;
import com.queuelite.support.MutableClock;
import java.time.Duration;
import java.util.Optional;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class ClinicServiceTest {
    private final AppConfig config = mock(AppConfig.class);
    private final ClinicRepository repository = mock(ClinicRepository.class);
    private final MutableClock clock = new MutableClock();
    private final ClinicService clinics = new ClinicService(config, repository, clock);
    private final Clinic row = mock(Clinic.class);

    @Test
    void concurrentReadersShareOneLookupUntilExpiry() {
        when(config.clinicSlug()).thenReturn("desk");
        when(repository.findBySlug("desk")).thenReturn(Optional.of(row));
        var results = IntStream.range(0, 100).parallel().mapToObj(i -> clinics.configured()).toList();
        assertThat(results).hasSize(100).containsOnly(row);
        clock.advance(Duration.ofSeconds(59));
        assertThat(clinics.configured()).isSameAs(row);
        verify(repository).findBySlug("desk");
        clock.advance(Duration.ofSeconds(1));
        assertThat(clinics.configured()).isSameAs(row);
        verify(repository, times(2)).findBySlug("desk");
        assertThatThrownBy(() -> clinics.resolve("other")).isInstanceOf(ApiException.class);
        verify(repository, never()).findBySlug("other");
    }

    @Test
    void cachedListingCannotHideAChangeToLiveIntakePolicy() {
        when(config.clinicSlug()).thenReturn("desk");
        Clinic changed = mock(Clinic.class);
        when(repository.findBySlug("desk")).thenReturn(Optional.of(row)).thenReturn(Optional.of(changed));
        assertThat(clinics.configured()).isSameAs(row);
        assertThat(clinics.resolve("desk")).isSameAs(changed);
        assertThat(clinics.configured()).isSameAs(row);
        verify(repository, times(2)).findBySlug("desk");
    }

    @Test
    void failedAndMissingLookupsAreNotCached() {
        when(config.clinicSlug()).thenReturn("desk");
        when(repository.findBySlug("desk")).thenThrow(new IllegalStateException())
                .thenReturn(Optional.empty()).thenReturn(Optional.of(row));
        assertThatThrownBy(clinics::configured).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(clinics::configured).isInstanceOf(ApiException.class);
        assertThat(clinics.configured()).isSameAs(row);
    }
}
